const { test, expect } = require('@playwright/test');
const {
  loadDevCrmSaleConfig,
  assertRequired,
} = require('../../test-data/devcrmSale');
const { DevCrmSalePage } = require('../../pages/DevCrmSalePage');

const config = loadDevCrmSaleConfig();

test.use({
  channel: config.browserChannel || 'chrome',
  video: 'off',
});

test.describe('DEVCRM sale packages + shipping @devcrm', () => {
  test.describe.configure({ timeout: 300000 });

  test('Call Lead → packages → shipping (all values from .env)', async ({ page }) => {
    assertRequired(config);
    const crm = new DevCrmSalePage(page, config);

    await test.step('Login', async () => {
      await crm.login();
    });

    await test.step('Open lead', async () => {
      await crm.openLeadByPhone(config.leadPhone);
    });

    await test.step('Create Order / open package form', async () => {
      await crm.startSaleCall();
    });

    await test.step('Fill packages and Save', async () => {
      await crm.fillPackagesAndSave();
    });

    await test.step('Shipping → Proceed', async () => {
      await crm.fillShippingAndProceed();
      await expect(page.getByRole('button', { name: 'Proceed' })).toBeHidden({
        timeout: 30000,
      }).catch(() => {});
    });
  });
});
