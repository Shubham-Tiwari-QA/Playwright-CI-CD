const { test, expect } = require('@playwright/test');

const BASE_URL = (process.env.SITE_BASE_URL || 'https://classmonitor.com').replace(/\/$/, '');

const PAGES = [
  { name: 'Home', path: '/', title: /ClassMonitor/i },
  { name: 'Login', path: '/login', title: /ClassMonitor Login/i },
  { name: 'Playgroup Learning Kit', path: '/playgroup', title: /ClassMonitor/i },
  { name: 'Nursery Learning Kit', path: '/nursery', title: /ClassMonitor/i },
  { name: 'Grammar Live Classes', path: '/grammar-live-class', title: /ClassMonitor/i },
  { name: 'Hindi Live Classes', path: '/hindi-live-class', title: /ClassMonitor/i },
];

test.describe('ClassMonitor daily site visit @storefront', () => {
  test.describe.configure({ timeout: 90000 });

  for (const pageInfo of PAGES) {
    test(`visits ${pageInfo.name}`, async ({ page }, testInfo) => {
      const response = await page.goto(`${BASE_URL}${pageInfo.path}`, {
        waitUntil: 'domcontentloaded',
      });

      expect(response, `${pageInfo.path} did not respond`).toBeTruthy();
      expect(
        response.status(),
        `${pageInfo.path} returned HTTP ${response && response.status()}`
      ).toBeLessThan(400);

      await expect(page).toHaveTitle(pageInfo.title);
      await expect(page.locator('body')).not.toContainText(/404|page not found/i);

      await testInfo.attach(pageInfo.name.replace(/\s+/g, '-').toLowerCase(), {
        body: await page.screenshot(),
        contentType: 'image/png',
      });
    });
  }
});
