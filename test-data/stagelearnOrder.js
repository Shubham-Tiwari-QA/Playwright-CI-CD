const path = require('path');
const { loadEnvFile } = require('../utils/helpers');

loadEnvFile(path.join(__dirname, '..', '.env'));

function env(name, fallback = '') {
  const value = process.env[name];
  if (value === undefined || value === null || String(value).trim() === '') {
    return fallback;
  }
  return String(value).trim();
}

/**
 * Stagelearn admin: Subscription Requests → Create Order.
 * Phone defaults to the same number used for DEVCRM sale.
 */
function loadStagelearnOrderConfig() {
  const phoneRaw = env('STAGELEARN_ORDER_PHONE', env('DEVCRM_LEAD_PHONE'));
  const phoneDigits = phoneRaw.replace(/\D/g, '');
  const phone10 = phoneDigits.slice(-10);

  return {
    browserChannel: env('PLAYWRIGHT_CHANNEL', env('DEVCRM_BROWSER_CHANNEL', 'chrome')),
    loginUrl: env(
      'STAGELEARN_ADMIN_LOGIN_URL',
      'https://stagelearn.classmonitor.com/learn/admin/login'
    ),
    email: env('STAGELEARN_ADMIN_EMAIL', env('DEVCRM_LOGIN_EMAIL')),
    password: env('STAGELEARN_ADMIN_PASSWORD'),
    rememberMe: env('STAGELEARN_REMEMBER_ME', '1') !== '0',
    // Number that got SALE in CRM — order must be created for this phone
    phone: phoneRaw,
    phone10,
    packagesButton: env('STAGELEARN_PACKAGES_BUTTON', 'packages ( 2 )'),
    createOrderText: env('STAGELEARN_CREATE_ORDER_TEXT', 'Create Order'),
    confirmButton: env('STAGELEARN_CONFIRM_BUTTON', 'Yes, Confirmed!'),
  };
}

function assertRequired(config) {
  const missing = [];
  if (!config.email) missing.push('STAGELEARN_ADMIN_EMAIL');
  if (!config.password) missing.push('STAGELEARN_ADMIN_PASSWORD');
  if (!config.phone10) missing.push('STAGELEARN_ORDER_PHONE or DEVCRM_LEAD_PHONE');
  if (missing.length) {
    throw new Error(`Missing required .env keys: ${missing.join(', ')}`);
  }
}

module.exports = {
  loadStagelearnOrderConfig,
  assertRequired,
};
