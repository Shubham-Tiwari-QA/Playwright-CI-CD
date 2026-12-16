const { test, expect } = require('@playwright/test');
const {
  loadDevCrmSaleConfig,
  assertRequired: assertDevCrm,
} = require('../../test-data/devcrmSale');
const {
  loadStagelearnOrderConfig,
  assertRequired: assertStagelearn,
} = require('../../test-data/stagelearnOrder');

const crmConfig = loadDevCrmSaleConfig();
const stageConfig = loadStagelearnOrderConfig();

test.describe('CRM-order env / config smoke @crm-order @smoke', () => {
  test('DEVCRM required .env keys are present', () => {
    expect(() => assertDevCrm(crmConfig)).not.toThrow();
    expect(crmConfig.email).toBeTruthy();
    expect(crmConfig.password).toBeTruthy();
    expect(crmConfig.leadPhone).toBeTruthy();
  });

  test('Stagelearn required .env keys are present', () => {
    expect(() => assertStagelearn(stageConfig)).not.toThrow();
    expect(stageConfig.email).toBeTruthy();
    expect(stageConfig.password).toBeTruthy();
  });

  test('Lead phone has at least 10 digits', () => {
    const phone10 = String(crmConfig.leadPhone || '')
      .replace(/\D/g, '')
      .slice(-10);
    expect(phone10.length).toBe(10);
  });

  test('Stagelearn order phone matches CRM lead phone (last 10)', () => {
    const crmPhone10 = String(crmConfig.leadPhone || '')
      .replace(/\D/g, '')
      .slice(-10);
    const stagePhone10 = String(stageConfig.phone10 || '')
      .replace(/\D/g, '')
      .slice(-10);
    expect(stagePhone10).toBe(crmPhone10);
  });

  test('Package qty/price from .env are numeric', () => {
    expect(Number(crmConfig.package1.quantity)).toBeGreaterThan(0);
    expect(Number(crmConfig.package1.price)).toBeGreaterThan(0);
    expect(Number(crmConfig.package2.quantity)).toBeGreaterThan(0);
    expect(Number(crmConfig.package2.price)).toBeGreaterThan(0);
  });

  test('Shipping fields from .env are filled', () => {
    expect(crmConfig.shipping.name).toBeTruthy();
    expect(crmConfig.shipping.email).toBeTruthy();
    expect(crmConfig.shipping.pincode).toBeTruthy();
    expect(crmConfig.shipping.country).toBeTruthy();
  });

  test('Browser channel defaults to chrome', () => {
    const channel =
      crmConfig.browserChannel || stageConfig.browserChannel || 'chrome';
    expect(channel).toMatch(/chrome/i);
  });
});
