const { test } = require('@playwright/test');

/**
 * Moved to tests/crm-order/ for a fuller report (env smoke + 10 serial flow cases).
 * Use: npm run test:crm-order   or   npm run test:crm-order:headed
 */
test.describe.skip('Deprecated — use tests/crm-order @e2e', () => {
  test('see npm run test:crm-order', () => {});
});
