const path = require('path');
const fs = require('fs');
const { loadEnvFile } = require('./helpers');

loadEnvFile(path.join(__dirname, '..', '.env'));

/** @type {import('mysql2/promise').Pool | null} */
let pool = null;

function env(name, fallback = '') {
  const value = process.env[name];
  if (value === undefined || value === null || String(value).trim() === '') {
    return fallback;
  }
  return String(value).trim();
}

/**
 * Read-only DB config for automation checks.
 * Prefer a staging replica / least-privilege user — never production write access.
 */
function getDbConfig() {
  return {
    host: env('MYSQL_HOST', env('DB_HOST', '127.0.0.1')),
    port: Number(env('MYSQL_PORT', env('DB_PORT', '3306'))),
    user: env('MYSQL_USER', env('DB_USER', 'root')),
    password: env('MYSQL_PASSWORD', env('DB_PASSWORD', '')),
    database: env('MYSQL_DATABASE', env('DB_NAME', 'classmonitor_qa')),
    waitForConnections: true,
    connectionLimit: Number(env('MYSQL_POOL_SIZE', '5')),
    namedPlaceholders: true,
    multipleStatements: true,
    dateStrings: true,
  };
}

function isDbConfigured() {
  // Local root with empty password still counts when MYSQL_ENABLED=1 or host is set.
  if (env('MYSQL_ENABLED', '').toLowerCase() === '0') {
    return false;
  }
  if (env('MYSQL_ENABLED', '').toLowerCase() === '1') {
    return true;
  }
  return Boolean(
    env('MYSQL_HOST') ||
      env('DB_HOST') ||
      env('MYSQL_USER') ||
      env('DB_USER') ||
      env('MYSQL_PASSWORD') ||
      env('DB_PASSWORD') ||
      env('MYSQL_DATABASE') ||
      env('DB_NAME')
  );
}

async function getPool() {
  if (!isDbConfigured()) {
    throw new Error(
      'MySQL is not configured. Set MYSQL_HOST / MYSQL_USER / MYSQL_PASSWORD / MYSQL_DATABASE in .env (see .env.example).'
    );
  }

  if (!pool) {
    let mysql;
    try {
      mysql = require('mysql2/promise');
    } catch {
      throw new Error(
        'mysql2 is not installed. Run: npm install mysql2 --save'
      );
    }
    pool = mysql.createPool(getDbConfig());
  }

  return pool;
}

async function query(sql, params = {}) {
  const db = await getPool();
  const [rows] = await db.execute(sql, params);
  return rows;
}

async function queryOne(sql, params = {}) {
  const rows = await query(sql, params);
  return Array.isArray(rows) ? rows[0] || null : null;
}

async function ping() {
  const row = await queryOne('SELECT 1 AS ok');
  return row?.ok === 1;
}

async function closePool() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

/**
 * Run a .sql file (supports multiple statements).
 * Use only for local QA schema/seed — not against production.
 */
async function runSqlFile(filePath) {
  const absolute = path.resolve(filePath);
  if (!fs.existsSync(absolute)) {
    throw new Error(`SQL file not found: ${absolute}`);
  }

  const sql = fs.readFileSync(absolute, 'utf8');
  const db = await getPool();
  await db.query(sql);
}

/**
 * Playwright helper: skip the test when DB env is missing.
 */
function skipWithoutDb(test) {
  test.skip(
    !isDbConfigured(),
    'Set MYSQL_* (or DB_*) in .env, then run: npm run db:setup'
  );
}

module.exports = {
  getDbConfig,
  isDbConfigured,
  getPool,
  query,
  queryOne,
  ping,
  closePool,
  runSqlFile,
  skipWithoutDb,
};
