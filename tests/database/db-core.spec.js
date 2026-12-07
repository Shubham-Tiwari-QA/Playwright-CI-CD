const { test, expect } = require('@playwright/test');
const {
  isDbConfigured,
  skipWithoutDb,
  ping,
  query,
  queryOne,
  closePool,
  getDbConfig,
} = require('../../utils/db');

test.describe('Database testing — MySQL core @database @mysql', () => {
  test.describe.configure({ mode: 'serial' });

  test.afterAll(async () => {
    await closePool().catch(() => {});
  });

  test('01 — MySQL env is configured', async () => {
    skipWithoutDb(test);
    const cfg = getDbConfig();
    expect(cfg.host).toBeTruthy();
    expect(cfg.user).toBeTruthy();
    expect(cfg.database).toBeTruthy();
    expect(cfg.port).toBeGreaterThan(0);
  });

  test('02 — connection ping (SELECT 1)', async () => {
    skipWithoutDb(test);
    await expect(ping()).resolves.toBe(true);
  });

  test('03 — required QA tables exist', async () => {
    skipWithoutDb(test);
    const tables = await query(
      `SELECT table_name AS name
       FROM information_schema.tables
       WHERE table_schema = DATABASE()
         AND table_name IN ('crm_leads','subscriptions','orders','batches','demo_enquiries')
       ORDER BY table_name`
    );
    const names = tables.map((r) => r.name || r.TABLE_NAME || r.Name);
    expect(names).toEqual(
      expect.arrayContaining([
        'batches',
        'crm_leads',
        'demo_enquiries',
        'orders',
        'subscriptions',
      ])
    );
  });

  test('04 — seed lead phone exists for subscription flow', async () => {
    skipWithoutDb(test);
    // Canonical QA seed row (sql/02_seed.sql). FLOW_PHONE may differ in .env;
    // db:setup also upserts that phone when present.
    const seedPhone = '8556007755';
    const lead = await queryOne(
      `SELECT phone, call_status, package_name
       FROM crm_leads
       WHERE phone = :phone
       LIMIT 1`,
      { phone: seedPhone }
    );
    expect(lead, `crm_leads missing seed phone ${seedPhone}`).toBeTruthy();
    expect(lead.call_status).toBeTruthy();

    const flowRaw = process.env.FLOW_PHONE;
    if (flowRaw) {
      const flowPhone = String(flowRaw).replace(/\D/g, '').slice(-10);
      if (flowPhone && flowPhone !== seedPhone) {
        const flowLead = await queryOne(
          `SELECT phone FROM crm_leads WHERE phone = :phone LIMIT 1`,
          { phone: flowPhone }
        );
        expect(
          flowLead,
          `FLOW_PHONE ${flowPhone} missing in crm_leads — re-run npm run db:setup`
        ).toBeTruthy();
      }
    }
  });

  test('05 — Sale lead has matching active subscription + confirmed order', async () => {
    skipWithoutDb(test);
    const phone = '8556007755';
    const lead = await queryOne(
      `SELECT * FROM crm_leads WHERE phone = :phone LIMIT 1`,
      { phone }
    );
    expect(lead.call_status).toMatch(/sale/i);

    const sub = await queryOne(
      `SELECT * FROM subscriptions
       WHERE phone = :phone AND status = 'active'
       ORDER BY id DESC LIMIT 1`,
      { phone }
    );
    expect(sub, 'active subscription missing').toBeTruthy();
    expect(sub.package_name).toContain('Public Speaking');

    const order = await queryOne(
      `SELECT * FROM orders
       WHERE phone = :phone AND status = 'confirmed'
       ORDER BY id DESC LIMIT 1`,
      { phone }
    );
    expect(order, 'confirmed order missing').toBeTruthy();
    expect(Number(order.amount)).toBeGreaterThan(0);
  });

  test('06 — batch is linked to subscription and has start_date', async () => {
    skipWithoutDb(test);
    const row = await queryOne(
      `SELECT b.id, b.status, b.start_date, b.teacher_name, s.phone
       FROM batches b
       JOIN subscriptions s ON s.id = b.subscription_id
       WHERE s.phone = :phone
       ORDER BY b.id ASC
       LIMIT 1`,
      { phone: '8556007755' }
    );
    expect(row).toBeTruthy();
    expect(row.start_date).toBeTruthy();
    expect(['scheduled', 'unassigned']).toContain(row.status);
  });

  test('07 — demo enquiry uniqueness rule sample (recent rows readable)', async () => {
    skipWithoutDb(test);
    const rows = await query(
      `SELECT phone, COUNT(*) AS cnt
       FROM demo_enquiries
       GROUP BY phone
       HAVING COUNT(*) >= 1
       ORDER BY cnt DESC`
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(String(row.phone).length).toBeGreaterThanOrEqual(10);
    }
  });

  test('08 — parameterized query rejects SQL injection pattern safely', async () => {
    skipWithoutDb(test);
    const evil = "8556007755' OR '1'='1";
    const row = await queryOne(
      `SELECT phone FROM crm_leads WHERE phone = :phone LIMIT 1`,
      { phone: evil }
    );
    expect(row).toBeNull();
  });
});

// Ensure describe does not hard-fail collection when mysql2 missing in odd CI images.
test.describe('Database testing — availability gate @database', () => {
  test('reports whether MySQL env is present', async () => {
    const configured = isDbConfigured();
    console.log(`[database] MYSQL configured: ${configured}`);
    expect(typeof configured).toBe('boolean');
  });
});
