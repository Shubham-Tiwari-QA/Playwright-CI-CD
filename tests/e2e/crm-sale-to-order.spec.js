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
});

test.describe('CRM sale → Stagelearn order (one flow) @e2e @devcrm @stagelearn', () => {
  test.describe.configure({ mode: 'serial', timeout: 600000 });

  test('DEVCRM SALE then Stagelearn Create Order for same phone', async ({ page }) => {
    assertDevCrm(crmConfig);
    assertStagelearn(stageConfig);

    const phone10 = String(crmConfig.leadPhone || '')
      .replace(/\D/g, '')
      .slice(-10);
    expect(phone10, 'CRM lead phone required').toBeTruthy();
    expect(
      stageConfig.phone10,
      'Stagelearn phone should match CRM sale phone'
    ).toBe(phone10);

    const crm = new DevCrmSalePage(page, crmConfig);
    const admin = new StagelearnOrderPage(page, stageConfig);

    await test.step('1) DEVCRM login + open lead', async () => {
      await crm.login();
      await crm.openLeadByPhone(crmConfig.leadPhone);
    });

    await test.step('2) DEVCRM Call Lead → SALE → packages → shipping', async () => {
      await crm.startSaleCall();
      await crm.fillPackagesAndSave();
      await crm.fillShippingAndProceed();
    });

    await test.step('3) Stagelearn login + Subscription Requests', async () => {
      await admin.login();
      await admin.openSubscriptionRequests();
    });

    let orderId;
    await test.step(`4) Create Order for ${phone10}`, async () => {
      orderId = await admin.createOrderForSalePhone();
      expect(orderId, 'Order id should be created for CRM sale phone').toBeTruthy();
    });

    await test.step('5) Batch Assignment (optional) + verify order', async () => {
      await admin.openBatchAssignmentIfPresent();
      await admin.assertOrderExistsForPhone();
      await expect(page.getByText(new RegExp(phone10))).toBeVisible();
    });
  });
});
