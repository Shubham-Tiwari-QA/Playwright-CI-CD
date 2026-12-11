const http = require('http');
const fs = require('fs');
const path = require('path');
const { loadEnvFile } = require('../../utils/helpers');
const { getStageData, clearCache } = require('./stage-data');
const {
  listRecentRecordings,
  resolveClassLink,
  buildAuditFromLink,
  COURSE_PLANS,
} = require('./link-audit');

loadEnvFile(path.join(__dirname, '..', '..', '.env'));

const PORT = Number(process.env.TEACHER_SUCCESS_PORT || process.env.PORT || 5179);
const PUBLIC = path.join(__dirname, 'public');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

function sendJson(res, status, body) {
  const raw = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(raw);
}

async function handleApi(req, res, urlPath) {
  if (urlPath === '/api/health') {
    sendJson(res, 200, {
      ok: true,
      service: 'teacher-success-demo',
      stage: process.env.PMA_BASE_URL || null,
      db: process.env.PMA_DATABASE || null,
    });
    return;
  }

  if (urlPath === '/api/teachers' || urlPath === '/api/overview') {
    try {
      const force = new URL(req.url, 'http://localhost').searchParams.get('refresh') === '1';
      if (force) clearCache();
      const data = await getStageData({ force });
      sendJson(res, 200, data);
    } catch (err) {
      sendJson(res, 502, {
        ok: false,
        error: err.message || String(err),
        hint: 'Check PMA_* in .env and stage_db access',
      });
    }
    return;
  }

  if (urlPath === '/api/recent-recordings') {
    try {
      const rows = await listRecentRecordings(15);
      sendJson(res, 200, { ok: true, recordings: rows, courses: Object.keys(COURSE_PLANS) });
    } catch (err) {
      sendJson(res, 502, { ok: false, error: err.message || String(err) });
    }
    return;
  }

  if (urlPath === '/api/resolve-link' && req.method === 'POST') {
    let body = '';
    for await (const chunk of req) body += chunk;
    let parsed = {};
    try {
      parsed = JSON.parse(body || '{}');
    } catch {
      sendJson(res, 400, { ok: false, error: 'Invalid JSON body' });
      return;
    }
    try {
      const link = String(parsed.link || '').trim();
      const sessionId = parsed.sessionId ? Number(parsed.sessionId) : null;
      const resolved = await resolveClassLink(link, sessionId);
      if (resolved.error && !resolved.found) {
        sendJson(res, 400, { ok: false, error: resolved.error });
        return;
      }
      sendJson(res, 200, { ok: true, resolved });
    } catch (err) {
      sendJson(res, 502, { ok: false, error: err.message || String(err) });
    }
    return;
  }

  if (urlPath === '/api/audit-link' && req.method === 'POST') {
    let body = '';
    for await (const chunk of req) body += chunk;
    let parsed = {};
    try {
      parsed = JSON.parse(body || '{}');
    } catch {
      sendJson(res, 400, { ok: false, error: 'Invalid JSON body' });
      return;
    }
    const link = String(parsed.link || '').trim();
    const sessionId = parsed.sessionId ? Number(parsed.sessionId) : null;
    const course = String(parsed.course || 'Phonics').trim();
    const teacherName = String(parsed.teacherName || '').trim();
    try {
      if (!link && !sessionId) {
        sendJson(res, 400, { ok: false, error: 'link or sessionId is required' });
        return;
      }
      const resolved = await resolveClassLink(link, sessionId);
      if (resolved.error && !resolved.found) {
        sendJson(res, 400, { ok: false, error: resolved.error });
        return;
      }
      const audit = buildAuditFromLink({
        link: resolved.inputLink || link || `session:${sessionId}`,
        course,
        teacherName,
        resolve: resolved,
      });
      sendJson(res, 200, {
        ok: true,
        resolved,
        audit,
      });
    } catch (err) {
      sendJson(res, 502, { ok: false, error: err.message || String(err) });
    }
    return;
  }

  sendJson(res, 404, { error: 'Not found' });
}

const server = http.createServer(async (req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);

  if (urlPath.startsWith('/api/')) {
    try {
      await handleApi(req, res, urlPath);
    } catch (err) {
      sendJson(res, 500, { error: err.message || String(err) });
    }
    return;
  }

  const safe = path.normalize(urlPath).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(PUBLIC, safe === path.sep || safe === '/' ? 'index.html' : safe);

  if (!filePath.startsWith(PUBLIC)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      filePath = path.join(PUBLIC, 'index.html');
    }
    fs.readFile(filePath, (readErr, data) => {
      if (readErr) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': TYPES[ext] || 'application/octet-stream' });
      res.end(data);
    });
  });
});

server.listen(PORT, () => {
  console.log(`Teacher Success demo → http://localhost:${PORT}`);
  console.log(`Stage API              → http://localhost:${PORT}/api/teachers`);
  console.log(`DB via PMA             → ${process.env.PMA_DATABASE || 'learning_platform'}`);
});
