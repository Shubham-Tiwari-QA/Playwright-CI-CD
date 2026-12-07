/**
 * Quick MySQL connectivity check for CI / local setup.
 * Usage: npm run db:check
 */
const path = require('path');
const { loadEnvFile } = require('../utils/helpers');
const {
  isDbConfigured,
  getDbConfig,
  ping,
  closePool,
} = require('../utils/db');

loadEnvFile(path.join(__dirname, '..', '.env'));

async function main() {
  if (!isDbConfigured()) {
    console.error(
      '[db:check] MySQL not configured. Copy MYSQL_* from .env.example into .env'
    );
    process.exit(2);
  }

  const cfg = getDbConfig();
  console.log(
    `[db:check] ${cfg.user}@${cfg.host}:${cfg.port}/${cfg.database}`
  );

  const ok = await ping();
  if (!ok) {
    throw new Error('SELECT 1 did not return ok=1');
  }

  console.log('[db:check] OK — MySQL is reachable');
  await closePool();
}

main().catch(async (err) => {
  console.error('[db:check] FAILED:', err.message);
  try {
    await closePool();
  } catch {
    /* ignore */
  }
  process.exit(1);
});
