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
 * All sale / package / shipping inputs come from .env.
 * Change any value there — nothing is hardcoded in the test.
 */
function loadDevCrmSaleConfig() {
  return {
    browserChannel: env('DEVCRM_BROWSER_CHANNEL', 'chrome'),
    baseUrl: env('DEVCRM_BASE_URL', 'https://devcrm.classmonitor.com').replace(/\/$/, ''),
    loginPath: env('DEVCRM_LOGIN_PATH', '/login'),
    leadsPath: env('DEVCRM_LEADS_PATH', '/admin/lead'),
    email: env('DEVCRM_LOGIN_EMAIL', env('CRM_USERNAME')),
    password: env('DEVCRM_LOGIN_PASSWORD', env('CRM_PASSWORD')),
    // Lead to open before Call Lead / Sale
    leadPhone: env('DEVCRM_LEAD_PHONE'),
    leadSearch: env('DEVCRM_LEAD_SEARCH', env('DEVCRM_LEAD_PHONE')),
    // Search phone across every lead tab until found (comma-separated paths).
    leadSearchTabs: env(
      'DEVCRM_LEAD_SEARCH_TABS',
      [
        '/admin/lead?show=20',
        '/admin/lead/leadbank?show=20',
        '/admin/lead/assigned?show=20',
        '/admin/lead/followup?show=20',
        '/admin/lead/leadVisits?visit=true&show=20',
        '/admin/lead/callhistory',
        '/admin/lead/distribution?assigntype=fresh',
        '/admin/lead/distribution?assigntype=repeat',
      ].join(',')
    ),
    // call_lead (codegen) | create_order
    entryMode: env('DEVCRM_ENTRY_MODE', 'call_lead'),
    callStatus: env('DEVCRM_CALL_STATUS', 'Sale'),
    createOrderButton: env('DEVCRM_CREATE_ORDER_BUTTON', 'Create Order'),
    // Optional first package dropdown value (selectOption). Leave blank if already chosen.
    package1: {
      value: env('DEVCRM_PKG1_VALUE'),
      quantity: env('DEVCRM_PKG1_QTY', '2'),
      price: env('DEVCRM_PKG1_PRICE', '2000'),
    },
    package2: {
      // codegen: selectOption('106') then selectOption('114')
      value: env('DEVCRM_PKG2_VALUE', '106'),
      trackValue: env('DEVCRM_PKG2_TRACK_VALUE', '114'),
      quantity: env('DEVCRM_PKG2_QTY', '22'),
      price: env('DEVCRM_PKG2_PRICE', '2000'),
    },
    childName: env('DEVCRM_CHILD_NAME', 'tyest'),
    childAge: env('DEVCRM_CHILD_AGE', '2'),
    // CRM SALE form requires Parent Name — default so empty .env never blocks Save.
    parentName: env('DEVCRM_PARENT_NAME', 'Test Parent'),
    shipping: {
      name: env('DEVCRM_SHIP_NAME', 'shubha'),
      email: env('DEVCRM_SHIP_EMAIL', 'shubham@yopmail.com'),
      street: env('DEVCRM_SHIP_STREET', 'indore'),
      locality: env('DEVCRM_SHIP_LOCALITY', 'indore'),
      // codegen selected 11 then 101 — final country wins
      country: env('DEVCRM_SHIP_COUNTRY', '101'),
      countryFirst: env('DEVCRM_SHIP_COUNTRY_FIRST', '11'),
      state: env('DEVCRM_SHIP_STATE', '4039'),
      city: env('DEVCRM_SHIP_CITY', '133430'),
      pincode: env('DEVCRM_SHIP_PINCODE', '482001'),
    },
  };
}

function assertRequired(config) {
  const missing = [];
  if (!config.email) missing.push('DEVCRM_LOGIN_EMAIL');
  if (!config.password) missing.push('DEVCRM_LOGIN_PASSWORD');
  if (!config.leadPhone && !config.leadSearch) missing.push('DEVCRM_LEAD_PHONE');
  if (missing.length) {
    throw new Error(
      `Missing required .env keys: ${missing.join(', ')}. Update .env and re-run.`
    );
  }
}

module.exports = {
  loadDevCrmSaleConfig,
  assertRequired,
};
