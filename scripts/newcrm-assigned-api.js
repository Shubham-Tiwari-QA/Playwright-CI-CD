#!/usr/bin/env node
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');

const root = path.resolve(__dirname, '..');
const port = Number(process.env.NEWCRM_ASSIGNED_API_PORT || 5061);
let running = false;

function send(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => { try { resolve(body ? JSON.parse(body) : {}); } catch { reject(new Error('Invalid JSON body')); } });
  });
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (req.method === 'GET' && url.pathname === '/api/health') return send(res, 200, { ok: true, service: 'newcrm-assigned-leads-api', port, running });
  if (req.method !== 'POST' || url.pathname !== '/api/assigned-leads/today') return send(res, 404, { ok: false, error: 'Use POST /api/assigned-leads/today' });
  if (running) return send(res, 409, { ok: false, error: 'NewCRM workflow is already running.' });
  try {
    const body = await readBody(req);
    running = true;
    const env = { ...process.env, NEWCRM_SHOW_BROWSER: '0', NEWCRM_EXECUTIVE_HOLD_MS: String(body.holdMs ?? 0) };
    const child = spawn(process.execPath, ['scripts/newcrm-assigned-today.js'], { cwd: root, env, windowsHide: true });
    let output = '', error = '';
    child.stdout.on('data', (data) => { output += data; });
    child.stderr.on('data', (data) => { error += data; });
    child.on('close', (code) => {
      running = false;
      if (code !== 0) return send(res, 500, { ok: false, error: error.trim() || output.trim() || `Workflow exited with code ${code}` });
      try { return send(res, 200, JSON.parse(output)); } catch { return send(res, 500, { ok: false, error: 'Workflow returned invalid JSON.', output }); }
    });
  } catch (error) { running = false; send(res, 400, { ok: false, error: error.message }); }
}).listen(port, '127.0.0.1', () => console.log(`NewCRM Assigned Leads API ready: http://127.0.0.1:${port}`));
