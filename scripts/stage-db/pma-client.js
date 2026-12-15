/**
 * Read-only phpMyAdmin client for staging MySQL.
 * Staging MySQL is NOT open on TCP 3306 from outside — only via
 * https://stagelearn.classmonitor.com/stage_db/
 *
 * Env (in .env):
 *   PMA_BASE_URL=https://stagelearn.classmonitor.com/stage_db
 *   PMA_USER=vijay
 *   PMA_PASSWORD=...
 *   PMA_DATABASE=learning_platform
 */
const path = require('path');
const { loadEnvFile } = require('../../utils/helpers');

loadEnvFile(path.join(__dirname, '..', '..', '.env'));

function env(name, fallback = '') {
  const value = process.env[name];
  if (value === undefined || value === null || String(value).trim() === '') {
    return fallback;
  }
  return String(value).trim();
}

function requireEnv(name) {
  const value = env(name);
  if (!value) {
    throw new Error(`Missing ${name} in .env`);
  }
  return value;
}

function cookieJar() {
  /** @type {Map<string, string>} */
  const jar = new Map();
  return {
    store(res) {
      const raw = res.headers.getSetCookie
        ? res.headers.getSetCookie()
        : [];
      const fallback = res.headers.get('set-cookie');
      const list = raw.length
        ? raw
        : fallback
          ? String(fallback).split(/,(?=[^;]+?=)/)
          : [];
      for (const line of list) {
        const part = String(line).split(';')[0];
        const eq = part.indexOf('=');
        if (eq > 0) {
          jar.set(part.slice(0, eq).trim(), part.slice(eq + 1).trim());
        }
      }
    },
    header() {
      return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
    },
  };
}

function extractToken(html) {
  const patterns = [
    /name="token"\s+value="([^"]+)"/i,
    /name='token'\s+value='([^']+)'/i,
    /"token"\s*:\s*"([^"]+)"/i,
    /token=([a-f0-9]{32,})/i,
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m) return m[1];
  }
  return '';
}

function extractSession(html) {
  const m =
    html.match(/name="set_session"\s+value="([^"]+)"/i) ||
    html.match(/name='set_session'\s+value='([^']+)'/i);
  return m ? m[1] : '';
}

async function login() {
  const base = requireEnv('PMA_BASE_URL').replace(/\/$/, '');
  const user = requireEnv('PMA_USER');
  const password = requireEnv('PMA_PASSWORD');
  const cookies = cookieJar();

  const loginPage = await fetch(`${base}/index.php`, {
    redirect: 'manual',
    headers: { 'User-Agent': 'ClassMonitor-Automation/1.0' },
  });
  cookies.store(loginPage);
  const loginHtml = await loginPage.text();
  let token = extractToken(loginHtml);
  const setSession = extractSession(loginHtml);

  const body = new URLSearchParams();
  body.set('pma_username', user);
  body.set('pma_password', password);
  body.set('server', '1');
  body.set('route', '/');
  body.set('lang', 'en');
  if (token) body.set('token', token);
  if (setSession) body.set('set_session', setSession);

  const res = await fetch(`${base}/index.php`, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Cookie: cookies.header(),
      'User-Agent': 'ClassMonitor-Automation/1.0',
      Origin: new URL(base).origin,
      Referer: `${base}/index.php`,
    },
    body,
  });
  cookies.store(res);

  // Follow redirects collecting cookies
  let location = res.headers.get('location');
  let html = '';
  if (location) {
    const abs = location.startsWith('http')
      ? location
      : new URL(location, base + '/').toString();
    const next = await fetch(abs, {
      redirect: 'follow',
      headers: {
        Cookie: cookies.header(),
        'User-Agent': 'ClassMonitor-Automation/1.0',
      },
    });
    cookies.store(next);
    html = await next.text();
  } else {
    html = await res.text();
  }

  const loggedIn =
    /Log out|logout|Database server|Server:\s*localhost/i.test(html) &&
    !/Welcome to phpMyAdmin/i.test(html.split('Database server')[0] || html);

  // Always refresh token from a logged-in page
  const home = await fetch(`${base}/index.php?route=/`, {
    headers: {
      Cookie: cookies.header(),
      'User-Agent': 'ClassMonitor-Automation/1.0',
    },
  });
  cookies.store(home);
  const homeHtml = await home.text();
  token = extractToken(homeHtml) || token;

  if (!/Log out|Database server|navigation/i.test(homeHtml)) {
    throw new Error(
      'phpMyAdmin login failed — check PMA_USER / PMA_PASSWORD'
    );
  }

  return { base, cookies, token, database: env('PMA_DATABASE', 'learning_platform') };
}

/**
 * Run a single SELECT (read-only). Returns array of row objects when possible.
 */
async function query(sql) {
  const session = await login();
  const db = session.database;
  const url = `${session.base}/index.php?route=/database/sql&db=${encodeURIComponent(db)}`;

  // Load SQL page for fresh token
  const page = await fetch(url, {
    headers: {
      Cookie: session.cookies.header(),
      'User-Agent': 'ClassMonitor-Automation/1.0',
    },
  });
  session.cookies.store(page);
  const pageHtml = await page.text();
  const token = extractToken(pageHtml) || session.token;

  const body = new URLSearchParams();
  body.set('db', db);
  body.set('table', '');
  body.set('sql_query', sql);
  body.set('ajax_request', 'true');
  body.set('ajax_page_request', 'true');
  // Avoid phpMyAdmin default 25-row browse cap for SELECT results.
  body.set('session_max_rows', '500');
  body.set('max_rows', '500');
  body.set('pos', '0');
  if (token) body.set('token', token);

  const res = await fetch(
    `${session.base}/index.php?route=/sql&db=${encodeURIComponent(db)}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: session.cookies.header(),
        'User-Agent': 'ClassMonitor-Automation/1.0',
        'X-Requested-With': 'XMLHttpRequest',
        Accept: 'application/json, text/javascript, */*; q=0.01',
        Referer: url,
      },
      body,
    }
  );
  session.cookies.store(res);
  const text = await res.text();

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = { raw: text.slice(0, 5000) };
  }

  const rows = extractRowsFromPmaHtml(
    typeof parsed?.message === 'string' ? parsed.message : ''
  );

  return {
    sql,
    db,
    success: Boolean(parsed?.success),
    rows,
    status: res.status,
    parsed,
  };
}

/** Parse phpMyAdmin result HTML into [{col: value}, ...] */
function extractRowsFromPmaHtml(html) {
  if (!html) return [];

  const headerMatch = [
    ...html.matchAll(
      /data-column="([^"]+)"[^>]*>\s*([\s\S]*?)\s*<\/th>/gi
    ),
  ];
  let columns = headerMatch.map((m) =>
    m[1]
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&#039;/g, "'")
  );

  const body = html.match(/<tbody>([\s\S]*?)<\/tbody>/i);
  if (!body) return [];

  const trs = [...body[1].matchAll(/<tr>([\s\S]*?)<\/tr>/gi)];
  const rows = [];
  for (const tr of trs) {
    const tds = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) =>
      m[1]
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&#039;/g, "'")
        .replace(/&quot;/g, '"')
        .trim()
    );
    if (!tds.length) continue;
    // phpMyAdmin often prefixes Edit/Copy/Delete action cells — align to data columns.
    const actionish = (v) =>
      /^(Edit|Copy|Delete|Show|Browse)$/i.test(String(v || '').trim()) ||
      /^DELETE FROM\b/i.test(String(v || '').trim());
    let values = tds;
    if (columns.length && values.length > columns.length) {
      const start = values.length - columns.length;
      const aligned = values.slice(start);
      const leading = values.slice(0, start);
      if (leading.every(actionish) || leading.some(actionish)) {
        values = aligned;
      }
    }
    // Drop pure action rows
    if (values.every(actionish)) continue;

    if (!columns.length) {
      columns = values.map((_, i) => `col${i + 1}`);
      rows.push(
        Object.fromEntries(values.map((v, i) => [columns[i], v]))
      );
      columns = [];
      continue;
    }
    const row = {};
    columns.forEach((c, i) => {
      row[c] = values[i] ?? null;
    });
    // Skip rows where primary-looking fields are still action labels
    const vals = Object.values(row);
    if (vals.some((v) => actionish(v) && vals.filter((x) => actionish(x)).length >= 2)) {
      continue;
    }
    rows.push(row);
  }
  return rows;
}

module.exports = {
  login,
  query,
  env,
  extractRowsFromPmaHtml,
};
