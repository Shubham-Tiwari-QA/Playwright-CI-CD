const { test, expect } = require('@playwright/test');
const {
  loadStagelearnOrderConfig,
  assertRequired,
} = require('../../test-data/stagelearnOrder');
const { StagelearnOrderPage } = require('../../pages/StagelearnOrderPage');

const config = loadStagelearnOrderConfig();

test.use({
  channel: config.browserChannel || 'chrome',
  video: 'off',
});

test.describe('Stagelearn create order from CRM sale phone @stagelearn', () => {
  test.describe.configure({ timeout: 300000 });

  test('Subscription Requests → Create Order for CRM sale number', async ({ page }) => {
    assertRequired(config);
    const admin = new StagelearnOrderPage(page, config);

    await test.step('Login stagelearn admin', async () => {
      await admin.login();
    });

    await test.step('Open Subscription Requests', async () => {
      await admin.openSubscriptionRequests();
    });

    let orderId;
    await test.step(`Create Order for phone ${config.phone10}`, async () => {
      orderId = await admin.createOrderForSalePhone();
      expect(orderId, 'Order id should be generated').toBeTruthy();
    });

    await test.step('Batch Assignment (if shown)', async () => {
      await admin.openBatchAssignmentIfPresent();
    });

    await test.step('Verify order exists for CRM sale phone', async () => {
      await admin.assertOrderExistsForPhone();
      await expect(page.getByText(new RegExp(config.phone10)).first()).toBeVisible();
    });
  });
});
