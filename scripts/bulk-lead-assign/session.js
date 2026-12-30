/**
 * Saved CRM login sessions, one per environment, kept in the gitignored playwright/.auth folder.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const https = require('https');
const http = require('http');
const tls = require('tls');

const defaultDir = path.join(__dirname, '..', '..', 'playwright', '.auth');

const fileFor = (config, kind, dir) => path.join(dir || defaultDir, `bulk-assign-${config.target}-${kind}.json`);
const accountKey = (config) => crypto.createHash('sha256').update(`${config.baseUrl}|${config.email || ''}`).digest('hex');

function readSaved(config, kind, dir) {
  try {
    const saved = JSON.parse(fs.readFileSync(fileFor(config, kind, dir), 'utf8'));
    return saved.account === accountKey(config) ? saved : null;
  } catch {
    return null;
  }
}

function writeSaved(config, kind, data, dir) {
  const file = fileFor(config, kind, dir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ account: accountKey(config), savedAt: Date.now(), data }), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

function readSession(config, dir) {
  const saved = readSaved(config, 'session', dir);
  return saved && saved.data && Array.isArray(saved.data.cookies) ? saved.data : null;
}

function saveSession(config, state, dir) {
  try {
    writeSaved(config, 'session', state, dir);
  } catch (err) {
    console.error(`Could not save the ${config.label} CRM session: ${err.message}`);
  }
}

function clearSession(config, dir) {
  fs.rmSync(fileFor(config, 'session', dir), { force: true });
}

function readCachedExecutives(config, dir) {
  const saved = readSaved(config, 'executives', dir);
  return saved && Array.isArray(saved.data) && saved.data.length ? saved.data : null;
}

function cacheExecutives(config, executives, dir) {
  if (!executives || !executives.length) return;
  try {
    writeSaved(config, 'executives', executives, dir);
  } catch (err) {
    console.error(`Could not save the ${config.label} executive list: ${err.message}`);
  }
}

function trustedCerts() {
  if (typeof tls.getCACertificates !== 'function') return undefined;
  return [...new Set([...tls.getCACertificates('default'), ...tls.getCACertificates('system')])];
}

const forHost = (cookie, host) => {
  const domain = String(cookie.domain || '').replace(/^\./, '');
  return host === domain || host.endsWith(`.${domain}`);
};

function get(url, cookies) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const secure = target.protocol === 'https:';
    const header = cookies.filter((c) => forHost(c, target.hostname)).map((c) => `${c.name}=${c.value}`).join('; ');
    const req = (secure ? https : http).get(target, {
      headers: { Cookie: header, Accept: 'text/html' },
      ...(secure ? { ca: trustedCerts() } : {}),
      timeout: 20000,
    }, (res) => {
      res.resume();
      resolve({ status: res.statusCode, headers: res.headers });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

function mergeCookies(cookies, setCookies, host) {
  const merged = [...cookies];
  (setCookies || []).forEach((line) => {
    const [pair, ...attrs] = line.split(';').map((x) => x.trim());
    const eq = pair.indexOf('=');
    if (eq < 1) return;
    const name = pair.slice(0, eq);
    const value = pair.slice(eq + 1);
    const opts = Object.fromEntries(attrs.map((x) => {
      const i = x.indexOf('=');
      return i < 0 ? [x.toLowerCase(), ''] : [x.slice(0, i).toLowerCase(), x.slice(i + 1)];
    }));
    let expires = -1;
    if (opts['max-age'] !== undefined) expires = Math.floor(Date.now() / 1000) + Number(opts['max-age']);
    else if (opts.expires) expires = Math.floor(new Date(opts.expires).getTime() / 1000);
    const index = merged.findIndex((c) => c.name === name && forHost(c, host));
    if (expires !== -1 && expires <= Date.now() / 1000) {
      if (index >= 0) merged.splice(index, 1);
      return;
    }
    if (index >= 0) {
      merged[index] = { ...merged[index], value, expires };
      return;
    }
    const sameSite = { strict: 'Strict', none: 'None' }[String(opts.samesite || '').toLowerCase()] || 'Lax';
    merged.push({
      name, value, expires, sameSite,
      domain: opts.domain ? `.${opts.domain.replace(/^\./, '')}` : host,
      path: opts.path || '/',
      httpOnly: 'httponly' in opts,
      secure: 'secure' in opts,
    });
  });
  return merged;
}

// Visiting an admin page also extends the CRM session.
// Returns 'valid', 'expired', or 'unknown' when CRM could not be reached.
async function checkSession(config, dir) {
  const state = readSession(config, dir);
  if (!state) return 'expired';
  let cookies = state.cookies;
  try {
    let url = `${config.baseUrl}/admin/dashboard`;
    for (let hop = 0; hop < 4; hop += 1) {
      const res = await get(url, cookies);
      cookies = mergeCookies(cookies, res.headers['set-cookie'], new URL(url).hostname);
      if (res.status === 200) {
        saveSession(config, { ...state, cookies }, dir);
        return 'valid';
      }
      if (res.status === 401 || res.status === 419) return 'expired';
      const { location } = res.headers;
      if (res.status < 300 || res.status >= 400 || !location) return 'unknown';
      const next = new URL(location, url);
      if (!next.pathname.startsWith('/admin')) return 'expired';
      url = next.href;
    }
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

module.exports = { readSession, saveSession, clearSession, checkSession, readCachedExecutives, cacheExecutives };
