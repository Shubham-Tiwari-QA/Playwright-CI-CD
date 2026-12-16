const { test, expect } = require('@playwright/test');
const { loadBuyOfflineConfig, assertRequired } = require('../../test-data/buyOffline');
const { BuyOfflinePage } = require('../../pages/BuyOfflinePage');

const config = loadBuyOfflineConfig();

test.use({
  channel: config.browserChannel || 'chrome',
  video: 'off',
});

test.describe('Stagelearn Buy Offline W/O OTP @stagelearn @buy-offline', () => {
  test.describe.configure({ timeout: 300000 });

  test('Buy a live-class package with offline payment', async ({ page }) => {
    assertRequired(config);
    const admin = new BuyOfflinePage(page, config);

    await test.step('Login stagelearn admin', async () => {
      await admin.login();
    });

    await test.step('Open Buy Offline W/O OTP', async () => {
      await admin.openBuyOffline();
    });

    await test.step(`Validate mobile ${config.phone10}`, async () => {
      await admin.validateMobile();
    });

    await test.step('Parents Profile (name, email, location)', async () => {
      await admin.fillParentProfileIfAsked();
    });

    await test.step(`Student + 1-1 package: ${config.packageText}`, async () => {
      await admin.fillStudentAndPackage();
    });

    await test.step('Mark Shipped Locally', async () => {
      await admin.markShippedLocally();
    });

    await test.step(`Offline payment ₹${config.amount}`, async () => {
      await admin.payOffline();
      await admin.assertPaymentSaved();
      await expect(page).not.toHaveURL(/\/admin\/login/i);
    });
  });
});
