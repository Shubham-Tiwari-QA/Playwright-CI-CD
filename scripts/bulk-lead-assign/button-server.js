/**
 * Bulk lead assignment panel for staging and production CRM.
 * Start: npm run bulk-assign:button
 * Open:  http://127.0.0.1:5062
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { loadEnvFile } = require('../../utils/helpers');
const { parseWhatsAppPaste, last7DaysWindow, dateFilterWindow, normalizeDateFilter } = require('./parse-whatsapp');
const { previewPaste, assignPaste, crmConfig, normalizeTarget, keepSessionsAlive } = require('./assign-leads');
const { recordAssignment, listHistory, readSkipped, recordSkipped, listSkipped, customWindow } = require('./history');

const root = path.join(__dirname, '..', '..');
loadEnvFile(path.join(root, '.env'));

const PORT = Number(process.env.BULK_ASSIGN_BUTTON_PORT || 5062);
const pagePath = path.join(__dirname, 'public', 'index.html');

function send(res, status, contentType, body) {
  res.writeHead(status, {
    'Content-Type': contentType,
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendJson(res, status, data) {
  send(res, status, 'application/json; charset=utf-8', JSON.stringify(data));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 500_000) req.destroy();
    });
    req.on('end', () => {
      try { resolve(JSON.parse(body || '{}')); } catch { reject(new Error('Invalid JSON')); }
    });
    req.on('error', reject);
  });
}

let running = false;
let job = null;
const runsFile = path.join(root, 'reports', 'bulk-lead-assign', 'runs.jsonl');

function logRun(entry) {
  try {
    fs.mkdirSync(path.dirname(runsFile), { recursive: true });
    fs.appendFileSync(runsFile, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
  } catch (err) {
    console.error(`Could not save run log: ${err.message}`);
  }
}

async function execute(current, text) {
  const { target, mode, includeSenders } = current;
  const onRow = (row, result) => {
    current.rows.push(row);
    if (!result) return;
    current.results.push(result);
    if (result.ok) return;
    try {
      recordSkipped({
        target,
        phone: result.phone,
        executive: result.executive || row.executive,
        sender: row.sender,
        status: result.skipped ? 'skipped' : 'failed',
        reason: result.error,
      });
    } catch (err) {
      console.error(`Could not save skipped lead ${result.phone}: ${err.message}`);
    }
  };
  try {
    // CRM lookup always searches every date; the date filter only applies to history.
    const data = mode === 'preview'
      ? await previewPaste(text, target, { onRow, includeSenders, keepOpen: true })
      : await assignPaste(text, {
        dryRun: false,
        keepOpen: true,
        includeSenders,
        target,
        onRow,
        onProgress: (result) => {
          if (!result.ok) return;
          try {
            recordAssignment({
              target,
              phone: result.phone,
              executive: result.executive,
              previous: result.previous,
            });
          } catch (err) {
            console.error(`Could not save history for ${result.phone}: ${err.message}`);
          }
        },
      });
    current.data = data;
    logRun({
      mode,
      target,
      text,
      includeSenders,
      rows: data.rows.map((row, i) => ({
        phone: row.phone,
        executive: row.executive,
        matched: row.matchedExecutive,
        ok: data.results ? data.results[i].ok : row.matchStatus === 'matched' && row.leadFound,
        error: data.results ? data.results[i].error : row.matchError || row.leadError,
      })),
    });
  } catch (err) {
    current.error = String(err && err.message ? err.message : err);
    logRun({ mode, target, text, error: current.error });
    console.error(`${mode} failed: ${current.error}`);
  } finally {
    current.done = true;
    running = false;
  }
}

// Import earlier skipped leads before any new run is logged.
try { readSkipped(); } catch (err) { console.error(`Could not load skipped leads: ${err.message}`); }

// CRM sessions last about two hours, so extend saved ones while the panel is idle.
const refreshSessions = () => {
  if (!running) keepSessionsAlive().catch((err) => console.error(`Could not refresh CRM session: ${err.message}`));
};
setTimeout(refreshSessions, 5000).unref();
setInterval(refreshSessions, 15 * 60 * 1000).unref();

process.on('unhandledRejection', (err) => console.error('Unhandled error:', err && err.message ? err.message : err));

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
  try {
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      return send(res, 200, 'text/html; charset=utf-8', fs.readFileSync(pagePath, 'utf8'));
    }
    if (req.method === 'GET' && url.pathname === '/logo.png') {
      return send(res, 200, 'image/png', fs.readFileSync(path.join(__dirname, 'public', 'logo.png')));
    }
    if (req.method === 'GET' && url.pathname === '/api/health') {
      return sendJson(res, 200, {
        ok: true,
        port: PORT,
        running,
        stage: crmConfig('stage').baseUrl,
        live: crmConfig('live').baseUrl,
        last7Days: last7DaysWindow().label,
        dateFilters: Object.fromEntries(
          ['today', 'yesterday', 'tomorrow', 'last7'].map((key) => [key, dateFilterWindow(key).label])
        ),
      });
    }
    if (req.method === 'GET' && url.pathname === '/api/history') {
      const target = normalizeTarget(url.searchParams.get('target'));
      const dateFilter = normalizeDateFilter({ dateFilter: url.searchParams.get('dateFilter') });
      const window = dateFilterWindow(dateFilter);
      return sendJson(res, 200, {
        ok: true,
        target,
        dateFilter,
        dateRange: window ? { name: window.name, label: window.label } : null,
        history: listHistory({ target, dateFilter }),
      });
    }
    if (req.method === 'GET' && url.pathname === '/api/skipped') {
      const target = normalizeTarget(url.searchParams.get('target'));
      const requested = url.searchParams.get('dateFilter');
      const date = url.searchParams.get('date') || '';
      if (requested === 'custom' && !customWindow(date)) {
        return sendJson(res, 400, { ok: false, error: 'Choose a valid date.' });
      }
      const dateFilter = requested === 'custom' ? 'custom' : normalizeDateFilter({ dateFilter: requested });
      return sendJson(res, 200, { ok: true, target, dateFilter, skipped: listSkipped({ target, dateFilter, date }) });
    }
    if (req.method === 'POST' && url.pathname === '/api/parse') {
      const body = await readJson(req);
      const parsed = parseWhatsAppPaste(body.text || '', { includeSenders: body.includeSenders });
      return sendJson(res, 200, { ok: true, ...parsed });
    }
    if (req.method === 'POST' && (url.pathname === '/api/preview' || url.pathname === '/api/assign')) {
      const body = await readJson(req);
      if (running) return sendJson(res, 409, { ok: false, error: 'Another request is already in progress. Please wait for it to finish.' });
      const text = String(body.text || '');
      if (!text.trim()) return sendJson(res, 400, { ok: false, error: 'Paste the assignment requests before continuing.' });
      const parsed = parseWhatsAppPaste(text, { includeSenders: body.includeSenders });
      running = true;
      const current = {
        id: String(Date.now()),
        mode: url.pathname === '/api/preview' ? 'preview' : 'assign',
        target: normalizeTarget(body.target),
        total: parsed.rows.length,
        includeSenders: parsed.senders.filter((x) => x.included).map((x) => x.phone),
        senders: parsed.senders,
        done: false,
        rows: [],
        results: [],
        data: null,
        error: '',
      };
      job = current;
      const finished = execute(current, text);
      // Long batches run in the background so the browser connection cannot time out.
      if (body.background) return sendJson(res, 202, { ok: true, jobId: current.id });
      await finished;
      if (current.error) return sendJson(res, 500, { ok: false, error: current.error });
      return sendJson(res, 200, current.data);
    }
    if (req.method === 'GET' && url.pathname === '/api/job') {
      const id = url.searchParams.get('id');
      if (!job || (id && job.id !== id)) {
        return id ? sendJson(res, 404, { ok: false, error: 'This request is no longer available. Check the assignment history.' }) : sendJson(res, 200, { ok: true, job: null });
      }
      return sendJson(res, 200, { ok: true, job });
    }
    return send(res, 404, 'text/plain; charset=utf-8', 'Not found');
  } catch (err) {
    if (res.headersSent) return res.end();
    return sendJson(res, 500, { ok: false, error: String(err && err.message ? err.message : err) });
  }
}).listen(PORT, '127.0.0.1', () => {
  console.log(`Bulk Lead Assign ready: http://127.0.0.1:${PORT}`);
  console.log('Stage: https://devcrm.classmonitor.com');
  console.log('Live:  https://newcrm.classmonitor.com');
});
