const { expect } = require('@playwright/test');

/**
 * Stagelearn admin order creation from Subscription Requests.
 * Creates order for the CRM sale phone from .env.
 * Resilient to sync delay, search filters, and re-runs (already ordered).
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

  phoneRows() {
    const phone10 = this.config.phone10;
    return this.page.locator('table tbody tr').filter({ hasText: new RegExp(phone10) });
  }

  pendingOrderRows() {
    return this.phoneRows().filter({ hasText: /Create Order/i });
  }

  /**
   * Prefer Full Pay (fresh CRM sale). Avoid Playwright locator.or() here —
   * nested locators under .or() break clicks on a.orderConfirmed.
   */
  async resolvePendingOrderRow() {
    const fullPay = this.pendingOrderRows().filter({ hasText: /Full Pay/i }).first();
    if (await fullPay.isVisible().catch(() => false)) {
      return fullPay;
    }
    const any = this.pendingOrderRows().first();
    if (await any.isVisible().catch(() => false)) {
      return any;
    }
    return null;
  }

  orderedPhoneRow() {
    return this.phoneRows().filter({ hasNotText: /Create Order/i }).first();
  }

  async findVisibleListSearch() {
    // Never use the nav "Search extras..." input — it matches /search/i but is hidden.
    const candidates = [
      this.page.getByPlaceholder(/Search Keywords here/i),
      this.page.getByPlaceholder(/^Search\.\.\.$/i),
      this.page.getByPlaceholder(/^Search$/i),
      this.page.locator(
        'input.form-control[placeholder*="Search" i]:not(#extras-menu-search):not([placeholder*="extras" i])'
      ),
    ];

    for (const locator of candidates) {
      const count = await locator.count();
      for (let i = 0; i < count; i += 1) {
        const el = locator.nth(i);
        if (await el.isVisible().catch(() => false)) {
          return el;
        }
      }
    }
    return null;
  }

  async searchKeywords(query) {
    const search = await this.findVisibleListSearch();
    if (!search) {
      return false;
    }

    await search.click();
    await search.fill('');
    await search.fill(String(query));

    // Magnifying-glass / submit next to the visible list search.
    const searchBtn = search
      .locator('xpath=ancestor::*[self::form or contains(@class,"input-group") or contains(@class,"row")][1]')
      .locator('button, a.btn, span.input-group-text')
      .filter({
        has: this.page.locator('i.fa-search, i.fas.fa-search, .ti-search, svg, i[class*="search"]'),
      })
      .first();

    if (await searchBtn.isVisible().catch(() => false)) {
      await searchBtn.click().catch(async () => {
        await search.press('Enter');
      });
    } else {
      await search.press('Enter');
    }

    await this.page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
    await this.page.waitForTimeout(1200);
    return true;
  }

  async refreshList() {
    const refresh = this.page
      .locator('button, a')
      .filter({
        has: this.page.locator(
          'i.fa-sync, i.fa-refresh, i.fas.fa-sync, i.fa-rotate, i.fa-redo, .ti-reload, .ti-refresh'
        ),
      })
      .first()
      .or(this.page.getByRole('button', { name: /refresh|reload/i }).first());

    if (await refresh.isVisible().catch(() => false)) {
      await refresh.click().catch(() => {});
      await this.page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
      await this.page.waitForTimeout(1000);
      return true;
    }

    await this.page.reload({ waitUntil: 'domcontentloaded' });
    await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
    await this.page.waitForTimeout(1000);
    return true;
  }

  extractOrderIdFromText(text) {
    const cleaned = String(text || '').replace(/\s+/g, ' ');
    // Prefer explicit order patterns, then any long digit run that is not the phone.
    const labeled = cleaned.match(/order\s*(?:id|#)?\s*[:#]?\s*(\d{5,})/i);
    if (labeled) return labeled[1];

    const phone10 = this.config.phone10;
    const digits = cleaned.match(/\b(\d{5,})\b/g) || [];
    const candidate = digits.find((d) => !d.includes(phone10) && d !== `91${phone10}`);
    return candidate || null;
  }

  async clearDateFiltersIfPresent() {
    // Narrow date ranges can hide a fresh CRM sale request.
    const dateInput = this.page
      .locator('input[placeholder*="date" i], input.daterangepicker, input[name*="date" i]')
      .first();
    if (!(await dateInput.isVisible().catch(() => false))) {
      return;
    }
    await dateInput.click().catch(() => {});
    const clearBtn = this.page.getByRole('button', { name: /clear|cancel|reset/i }).first();
    if (await clearBtn.isVisible().catch(() => false)) {
      await clearBtn.click().catch(() => {});
      await this.page.waitForTimeout(800);
    }
  }

  /**
   * Poll Subscription Requests until the CRM phone appears (sync can lag).
   * Returns { status: 'pending'|'ordered', row } or null if not found.
   */
  async waitForPhoneOnRequests() {
    const phone10 = this.config.phone10;
    const syncTimeout = Number(this.config.syncTimeoutMs) || 180000;
    const pollMs = Number(this.config.pollMs) || 5000;
    const deadline = Date.now() + syncTimeout;
    const searchQueries = [phone10, `91 ${phone10}`, `91${phone10}`, this.config.phone].filter(
      Boolean
    );

    let attempt = 0;
    await this.clearDateFiltersIfPresent();

    while (Date.now() < deadline) {
      attempt += 1;
      const query = searchQueries[(attempt - 1) % searchQueries.length];
      await this.searchKeywords(query);

      const pending = await this.resolvePendingOrderRow();
      if (pending) {
        return { status: 'pending', row: pending };
      }

      const ordered = this.orderedPhoneRow();
      if (await ordered.isVisible().catch(() => false)) {
        return { status: 'ordered', row: ordered };
      }

      // Unfiltered list — catch rows search missed.
      if (attempt % 2 === 0) {
        await this.searchKeywords('');
        const pendingAny = await this.resolvePendingOrderRow();
        if (pendingAny) {
          return { status: 'pending', row: pendingAny };
        }
        if (await this.orderedPhoneRow().isVisible().catch(() => false)) {
          return { status: 'ordered', row: this.orderedPhoneRow() };
        }
      }

      await this.refreshList();
      // After refresh, Extras deep-link can be lost — re-open requests if needed.
      const onRequests = await this.page
        .getByRole('heading', { name: /Subscriptions Requests/i })
        .isVisible()
        .catch(() => false);
      if (!onRequests) {
        await this.openSubscriptionRequests();
      }
      await this.page.waitForTimeout(pollMs);
    }

    return null;
  }

  async createOrderForSalePhone() {
    const phone10 = this.config.phone10;
    const found = await this.waitForPhoneOnRequests();

    if (!found) {
      // Last resort: order may already exist under Orders (re-run / env reuse).
      const existing = await this.findExistingOrderId();
      if (existing) {
        this.lastOrderId = existing;
        return existing;
      }
      throw new Error(
        `No Subscription Request / Order found for CRM sale phone ${phone10}. ` +
          `Wait for CRM→Stagelearn sync, or confirm SALE completed for this phone in .env.`
      );
    }

    if (found.status === 'ordered') {
      const orderText = await found.row.innerText();
      this.lastOrderId = this.extractOrderIdFromText(orderText);
      return this.lastOrderId;
    }

    const row = found.row;
    this.lastOrderId = await this.confirmCreateOrderOnRow(row);
    if (this.lastOrderId) {
      return this.lastOrderId;
    }

    // Fallbacks if redirect/order id was missed.
    if (await this.page.getByRole('link', { name: /Batch Assignment for/i }).isVisible().catch(() => false)) {
      this.lastOrderId = 'created';
      return this.lastOrderId;
    }

    const existing = await this.findExistingOrderId();
    if (existing) {
      this.lastOrderId = existing;
      return existing;
    }

    throw new Error(`Order was not created for CRM sale phone ${phone10}`);
  }

  async confirmCreateOrderOnRow(row) {
    await row.scrollIntoViewIfNeeded().catch(() => {});

    // Real control: <a class="btn orderConfirmed" data-subid="...">Create Order</a>
    const createOrder = row
      .locator('a.orderConfirmed')
      .filter({ hasText: /^Create Order$/i })
      .first();

    await expect(createOrder, 'Create Order missing in phone row').toBeVisible({ timeout: 15000 });
    const subId = await createOrder.getAttribute('data-subid');
    // Match working manual/probe path: plain click on a.orderConfirmed
    await createOrder.click({ force: true });
    await this.page.waitForTimeout(800);

    // Modal copy: "Are you sure?" / "You are going to create an order..."
    await expect(
      this.page.getByText(/You are going to create an order/i),
      'Create Order confirm modal missing'
    ).toBeVisible({ timeout: 20000 });

    const confirm = this.page.getByRole('button', { name: /Yes,\s*Confirmed!/i });
    await expect(confirm, 'Yes, Confirmed! missing').toBeVisible({ timeout: 10000 });

    const [response] = await Promise.all([
      this.page.waitForResponse(
        (res) =>
          /createOrderBySub/i.test(res.url()) &&
          res.request().method() === 'POST',
        { timeout: 60000 }
      ),
      confirm.click({ force: true }),
    ]);

    if (!response.ok()) {
      const body = await response.text().catch(() => '');
      throw new Error(
        `createOrderBySub failed (${response.status()}) subid=${subId || '?'}: ${body.slice(0, 300)}`
      );
    }

    // Success redirects to /offline/buy/confirmation/<orderId>
    await this.page.waitForURL(/\/confirmation\/\d+/i, { timeout: 60000 });
    await this.page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
    await this.page.waitForTimeout(1000);

    const urlMatch = this.page.url().match(/\/confirmation\/(\d+)/i);
    if (urlMatch) {
      this.lastOrderId = urlMatch[1];
      return this.lastOrderId;
    }

    return null;
  }

  async findExistingOrderId() {
    const phone10 = this.config.phone10;
    const openedOrders = await this.openOrders();
    if (!openedOrders) {
      await this.openSubscriptions();
    }

    await this.searchKeywords(phone10);
    const hit = this.page.locator('table tbody tr, body').filter({ hasText: new RegExp(phone10) }).first();
    if (!(await hit.isVisible().catch(() => false))) {
      return null;
    }
    const text = await hit.innerText().catch(() => '');
    return this.extractOrderIdFromText(text) || 'existing';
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

    // Confirmation page after Create Order already proves success.
    if (/\/confirmation\/\d+/i.test(this.page.url())) {
      await expect(this.page.getByText(new RegExp(phone10))).toBeVisible({ timeout: 15000 });
      return;
    }

    if (await this.orderedPhoneRow().isVisible().catch(() => false)) {
      return;
    }

    const openedOrders = await this.openOrders();
    if (!openedOrders) {
      await this.openSubscriptions();
    }

    await this.searchKeywords(phone10);

    const hit = this.page.locator('table tbody, body').getByText(new RegExp(phone10));
    await expect(
      hit.first(),
      `Order/subscription not found for CRM sale phone ${phone10}`
    ).toBeVisible({ timeout: 45000 });
  }
}

module.exports = { StagelearnOrderPage };
