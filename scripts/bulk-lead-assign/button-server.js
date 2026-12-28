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
const { previewPaste, assignPaste, crmConfig, normalizeTarget } = require('./assign-leads');
const { recordAssignment, listHistory } = require('./history');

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
    if (req.method === 'POST' && url.pathname === '/api/parse') {
      const body = await readJson(req);
      const parsed = parseWhatsAppPaste(body.text || '');
      return sendJson(res, 200, { ok: true, ...parsed });
    }
    if (req.method === 'POST' && (url.pathname === '/api/preview' || url.pathname === '/api/assign')) {
      if (running) return sendJson(res, 409, { ok: false, error: 'Another request is already in progress. Please wait for it to finish.' });
      running = true;
      try {
        const body = await readJson(req);
        const text = String(body.text || '');
        const target = normalizeTarget(body.target);
        if (!text.trim()) return sendJson(res, 400, { ok: false, error: 'Paste the assignment requests before continuing.' });
        // CRM lookup always searches every date; the date filter only applies to history.
        const data = url.pathname === '/api/preview'
          ? await previewPaste(text, target)
          : await assignPaste(text, {
            dryRun: false,
            target,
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
        return sendJson(res, 200, data);
      } finally {
        running = false;
      }
    }
    return send(res, 404, 'text/plain; charset=utf-8', 'Not found');
  } catch (err) {
    running = false;
    return sendJson(res, 500, { ok: false, error: String(err && err.message ? err.message : err) });
  }
}).listen(PORT, '127.0.0.1', () => {
  console.log(`Bulk Lead Assign ready: http://127.0.0.1:${PORT}`);
  console.log('Stage: https://devcrm.classmonitor.com');
  console.log('Live:  https://newcrm.classmonitor.com');
});
