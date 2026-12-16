/**
 * Run a read-only SQL query against staging via phpMyAdmin.
 *
 * Usage:
 *   node scripts/stage-db/query.js "SELECT COUNT(*) AS c FROM batch_lifecycle_logs"
 *   npm run db:stage -- "SHOW TABLES LIKE '%batch%'"
 */
const { query } = require('./pma-client');

async function main() {
  const sql = process.argv.slice(2).join(' ').trim();
  if (!sql) {
    console.error('Usage: node scripts/stage-db/query.js "SELECT ..."');
    process.exit(2);
  }

  // Hard block destructive statements for safety.
  if (/\b(insert|update|delete|drop|alter|truncate|create|replace|grant|revoke)\b/i.test(sql)) {
    console.error('Refused: only read-only SELECT/SHOW/DESCRIBE queries allowed.');
    process.exit(1);
  }

  const result = await query(sql);
  if (!result.success) {
    console.error('[db:stage] Query failed');
    console.error(JSON.stringify(result.parsed?.errors || result.parsed, null, 2));
    process.exit(1);
  }

  if (result.rows.length) {
    console.table(result.rows);
    console.log(`[db:stage] ${result.rows.length} row(s) from ${result.db}`);
  } else {
    console.log('[db:stage] success, 0 rows (or non-tabular result)');
  }
}

main().catch((err) => {
  console.error('[db:stage]', err.message);
  process.exit(1);
});
