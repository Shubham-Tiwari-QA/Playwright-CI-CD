const { expect } = require('@playwright/test');

/**
 * Stagelearn admin order creation from Subscription Requests.
 * Creates order for the CRM sale phone from .env.
 */
class StagelearnOrderPage {
  constructor(page, config) {
    this.page = page;
    this.config = config;
  }

  async login() {
    await this.page.goto(this.config.loginUrl, { waitUntil: 'domcontentloaded' });
    await this.page.getByRole('textbox', { name: 'E-Mail Address' }).fill(this.config.email);
    await this.page.getByRole('textbox', { name: 'Password' }).fill(this.config.password);
    if (this.config.rememberMe) {
      await this.page.getByRole('checkbox', { name: 'Remember Me' }).check();
    }
    await this.page.getByRole('button', { name: 'Login' }).click();
    await this.page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
    await expect(
      this.page.getByRole('link', { name: /Extras/i }),
      'Login failed — Extras menu not visible'
    ).toBeVisible({ timeout: 45000 });
  }

  async openSubscriptionRequests() {
    await this.page.getByRole('link', { name: /Extras/i }).click();
    await this.page.getByRole('link', { name: /Subscriptions Requests/i }).click();
    await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
    await this.page.waitForTimeout(1500);
  }

  pendingOrderRow() {
    const phone10 = this.config.phone10;
    return this.page
      .locator('table tbody tr')
      .filter({ hasText: new RegExp(phone10) })
      .filter({ hasText: /Create Order/i })
      .first();
  }

  async createOrderForSalePhone() {
    const phone10 = this.config.phone10;
    const row = this.pendingOrderRow();

    await expect(
      row,
      `No pending Create Order row found for CRM sale phone ${phone10}`
    ).toBeVisible({ timeout: 30000 });

    // Optional expand (codegen); ignore if already expanded.
    const packagesBtn = row.getByRole('button', { name: /packages\s*\(/i });
    if (await packagesBtn.isVisible().catch(() => false)) {
      await packagesBtn.click().catch(() => {});
      await this.page.waitForTimeout(500);
    }

    const createOrder = row.getByText(/Create Order/i).first();
    await expect(createOrder, 'Create Order missing in phone row').toBeVisible();
    await createOrder.click();

    const confirm = this.page.getByRole('button', {
      name: /Yes,\s*Confirmed!/i,
    });
    await expect(confirm, 'Yes, Confirmed! missing').toBeVisible({ timeout: 20000 });
    await confirm.click();
    await this.page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
    await this.page.waitForTimeout(2000);

    // After create, same phone row should show an order id (not Create Order).
    const orderedRow = this.page
      .locator('table tbody tr')
      .filter({ hasText: new RegExp(phone10) })
      .filter({ hasNotText: /Create Order/i })
      .first();

    await expect(
      orderedRow,
      `Order was not created for CRM sale phone ${phone10}`
    ).toBeVisible({ timeout: 30000 });

    const orderText = (await orderedRow.innerText()).replace(/\s+/g, ' ');
    const orderMatch = orderText.match(/\b(\d{6,})\b/);
    this.lastOrderId = orderMatch ? orderMatch[1] : null;
    return this.lastOrderId;
  }

  async openBatchAssignmentIfPresent() {
    const batch = this.page.getByRole('link', { name: /Batch Assignment for/i });
    if (await batch.isVisible({ timeout: 5000 }).catch(() => false)) {
      await batch.click();
      await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
      return true;
    }
    return false;
  }

  async openSubscriptions() {
    await this.page.getByRole('link', { name: /^?\s*Subscriptions$/i }).click().catch(async () => {
      await this.page.getByRole('link', { name: /Subscriptions/i }).first().click();
    });
    await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
  }

  async openOrders() {
    const orders = this.page.getByRole('link', { name: /^?\s*Orders$/i });
    if (await orders.count()) {
      await orders.first().click();
      await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
      return true;
    }
    return false;
  }

  async assertOrderExistsForPhone() {
    const phone10 = this.config.phone10;

    // Prefer Orders page if available; else Subscriptions list/search.
    const openedOrders = await this.openOrders();
    if (!openedOrders) {
      await this.openSubscriptions();
    }

    const search = this.page
      .getByPlaceholder(/search|phone|mobile|email|name|order/i)
      .or(this.page.locator('input[type="search"], input[name*="search" i]'))
      .first();

    if (await search.isVisible().catch(() => false)) {
      await search.fill(phone10);
      await search.press('Enter').catch(() => {});
      await this.page.waitForTimeout(1500);
    }

    const hit = this.page.locator('body').getByText(new RegExp(phone10));
    await expect(
      hit.first(),
      `Order/subscription not found for CRM sale phone ${phone10}`
    ).toBeVisible({ timeout: 30000 });
  }
}

module.exports = { StagelearnOrderPage };
