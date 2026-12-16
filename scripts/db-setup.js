/**
 * Create / refresh the local QA MySQL schema + seed data.
 *
 * Usage:
 *   npm run db:setup
 *
 * Requires MYSQL_* in .env (see .env.example).
 */
const path = require('path');
const mysql = require('mysql2/promise');
const { loadEnvFile } = require('../utils/helpers');
const { getDbConfig, closePool } = require('../utils/db');

loadEnvFile(path.join(__dirname, '..', '.env'));

async function main() {
  const cfg = getDbConfig();
  console.log(
    `[db:setup] Connecting to ${cfg.user}@${cfg.host}:${cfg.port} (create DB if needed)...`
  );

  const root = await mysql.createConnection({
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    multipleStatements: true,
  });

  const schemaPath = path.join(__dirname, '..', 'sql', '01_schema.sql');
  const seedPath = path.join(__dirname, '..', 'sql', '02_seed.sql');
  const fs = require('fs');

  await root.query(fs.readFileSync(schemaPath, 'utf8'));
  console.log('[db:setup] Schema applied:', schemaPath);

  await root.changeUser({ database: cfg.database });
  await root.query(fs.readFileSync(seedPath, 'utf8'));
  console.log('[db:setup] Seed applied:', seedPath);

  // Keep DB aligned with the phone used by UI subscription-flow tests.
  const flowPhone = String(process.env.FLOW_PHONE || '')
    .replace(/\D/g, '')
    .slice(-10);
  if (flowPhone && flowPhone !== '8556007755') {
    await root.execute(
      `INSERT INTO crm_leads (phone, parent_name, email, call_status, package_name, amount)
       VALUES (?, 'Test automation', 'automation@classmonitor.com', 'Sale',
               'Public Speaking - 30 Sessions', 1200.00)
       ON DUPLICATE KEY UPDATE
         call_status = VALUES(call_status),
         package_name = VALUES(package_name),
         amount = VALUES(amount)`,
      [flowPhone]
    );
    await root.execute(
      `INSERT INTO subscriptions (phone, student_name, package_name, package_id, amount, status, source)
       SELECT ?, 'Child automation', 'Public Speaking - 30 Sessions', 63, 1200.00, 'active', 'buy_offline'
       FROM DUAL
       WHERE NOT EXISTS (
         SELECT 1 FROM subscriptions WHERE phone = ? AND status = 'active' LIMIT 1
       )`,
      [flowPhone, flowPhone]
    );
    console.log('[db:setup] Upserted FLOW_PHONE into crm_leads/subscriptions:', flowPhone);
  }

  const [counts] = await root.query(`
    SELECT
      (SELECT COUNT(*) FROM crm_leads) AS leads,
      (SELECT COUNT(*) FROM subscriptions) AS subscriptions,
      (SELECT COUNT(*) FROM orders) AS orders,
      (SELECT COUNT(*) FROM batches) AS batches,
      (SELECT COUNT(*) FROM demo_enquiries) AS demos
  `);
  console.log('[db:setup] Row counts:', counts[0]);

  await root.end();
  await closePool();
  console.log('[db:setup] Done. Run: npm run test:db');
}

main().catch(async (err) => {
  console.error('[db:setup] FAILED:', err.message);
  console.error(
    'Tips: start MySQL, set MYSQL_HOST/USER/PASSWORD/DATABASE in .env, then retry.'
  );
  try {
    await closePool();
  } catch {
    /* ignore */
  }
  process.exit(1);
});
