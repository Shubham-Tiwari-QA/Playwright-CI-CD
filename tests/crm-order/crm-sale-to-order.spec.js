const { test, expect } = require('@playwright/test');
const {
  loadDevCrmSaleConfig,
  assertRequired: assertDevCrm,
} = require('../../test-data/devcrmSale');
const {
  loadStagelearnOrderConfig,
  assertRequired: assertStagelearn,
} = require('../../test-data/stagelearnOrder');
const { DevCrmSalePage } = require('../../pages/DevCrmSalePage');
const { StagelearnOrderPage } = require('../../pages/StagelearnOrderPage');

const crmConfig = loadDevCrmSaleConfig();
const stageConfig = loadStagelearnOrderConfig();

test.use({
  channel: crmConfig.browserChannel || stageConfig.browserChannel || 'chrome',
  video: 'off',
  viewport: { width: 1600, height: 900 },
});

/**
 * One shared browser page across serial cases so report shows many cases
 * while still running the real CRM → Stagelearn flow once.
 */
test.describe('CRM sale → Stagelearn order flow @e2e @devcrm @stagelearn @crm-order', () => {
  test.describe.configure({ mode: 'serial', timeout: 900000 });

  /** @type {import('@playwright/test').Page} */
  let page;
  /** @type {DevCrmSalePage} */
  let crm;
  /** @type {StagelearnOrderPage} */
  let admin;
  let phone10 = '';
  let orderId = '';

  test.beforeAll(async ({ browser }) => {
    assertDevCrm(crmConfig);
    stageConfig.phone = crmConfig.leadPhone;
    stageConfig.phone10 = String(crmConfig.leadPhone || '')
      .replace(/\D/g, '')
      .slice(-10);
    assertStagelearn(stageConfig);
    phone10 = stageConfig.phone10;

    const context = await browser.newContext({
      viewport: { width: 1600, height: 900 },
    });
    page = await context.newPage();
    crm = new DevCrmSalePage(page, crmConfig);
    admin = new StagelearnOrderPage(page, stageConfig);
  });

  test.afterAll(async () => {
    // Never let a stuck Livewire page hang the Jenkins agent.
    await Promise.race([
      (async () => {
        await page?.close().catch(() => {});
        await page?.context()?.close().catch(() => {});
      })(),
      new Promise((resolve) => setTimeout(resolve, 10000)),
    ]);
  });

  test('01 — .env phone is ready for CRM + Stagelearn', async () => {
    expect(phone10, 'CRM lead phone required').toBeTruthy();
    expect(phone10.length).toBe(10);
    expect(stageConfig.phone10).toBe(phone10);
  });

  test('02 — DEVCRM login succeeds', async () => {
    await crm.login();
    await expect(page).toHaveURL(/\/admin\//, { timeout: 45000 });
  });

  test('03 — Open My Leads lead from DEVCRM_LEAD_PHONE only', async () => {
    await crm.openLeadByPhone(crmConfig.leadPhone);
    await expect(page.getByText(new RegExp(phone10)).first()).toBeVisible({
      timeout: 20000,
    });
  });

  test('04 — Call Lead → SALE opens package form', async () => {
    await crm.startSaleCall();
    await expect(
      page.getByRole('spinbutton', { name: /^Quantity$/i }).first()
    ).toBeVisible({ timeout: 30000 });
  });

  test('05 — Fill packages from .env and Save', async () => {
    await crm.fillPackagesAndSave();
  });

  test('06 — Shipping → Proceed completes CRM sale', async () => {
    await crm.fillShippingAndProceed();
    // Allow CRM → Stagelearn subscription sync.
    await page.waitForTimeout(5000);
  });

  test('07 — Stagelearn admin login succeeds', async () => {
    await admin.login();
    await expect(page.getByRole('link', { name: /Extras/i })).toBeVisible({
      timeout: 45000,
    });
  });

  test('08 — Open Subscriptions Requests', async () => {
    await admin.openSubscriptionRequests();
    await expect(
      page.getByRole('heading', { name: /Subscriptions Requests/i })
    ).toBeVisible({ timeout: 30000 });
  });

  test('09 — Create Order for CRM sale phone', async () => {
    orderId = await admin.createOrderForSalePhone();
    expect(orderId, 'Order id should be created for CRM sale phone').toBeTruthy();
  });

  test('10 — Batch Assignment (optional) + verify phone on confirmation/orders', async () => {
    await admin.openBatchAssignmentIfPresent();
    await admin.assertOrderExistsForPhone();
    await expect(page.getByText(new RegExp(phone10)).first()).toBeVisible();
  });
});
