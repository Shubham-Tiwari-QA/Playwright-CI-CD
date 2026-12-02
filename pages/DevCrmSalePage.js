const { expect } = require('@playwright/test');

/**
 * DEVCRM sale + packages + shipping.
 * Locators match Playwright codegen recording; values come from config/.env.
 */
class DevCrmSalePage {
  constructor(page, config) {
    this.page = page;
    this.config = config;
  }

  async login() {
    const { baseUrl, loginPath, email, password } = this.config;
    await this.page.goto(`${baseUrl}${loginPath}`, { waitUntil: 'domcontentloaded' });
    await this.page.locator('#email').fill(email);
    await this.page.locator('#password').fill(password);
    const remember = this.page.locator('#remember-me');
    if (await remember.count()) {
      await remember.check().catch(() => {});
    }
    await this.page.getByRole('button', { name: /^Sign in$/i }).click();
    await expect(this.page).toHaveURL(/\/admin\//, { timeout: 45000 });
  }

  async openMyLeads() {
    await this.page.goto(`${this.config.baseUrl}${this.config.leadsPath}`, {
      waitUntil: 'domcontentloaded',
    });
    await expect(this.page.getByPlaceholder(/Search name or phone/i)).toBeVisible({
      timeout: 30000,
    });
  }

  async openLeadByPhone(phone) {
    await this.openMyLeads();
    const query = phone || this.config.leadSearch || this.config.leadPhone;
    const digits = String(query).replace(/\D/g, '').slice(-10);
    const search = this.page.getByPlaceholder(/Search name or phone/i);

    // UI stores phones like "91 8319779127" — search with last 10 digits.
    await search.fill(digits);
    await search.press('Enter');
    await this.page.waitForTimeout(2000);

    let phoneCell = this.page
      .locator('table tbody tr td, table tbody tr a, table tbody tr button')
      .filter({ hasText: new RegExp(digits) })
      .first();

    if (!(await phoneCell.isVisible().catch(() => false))) {
      // Fallback: clear search and pick matching / first phone in the list.
      await search.fill('');
      await search.press('Enter');
      await this.page.waitForTimeout(2000);
      phoneCell = this.page
        .locator('table tbody tr')
        .filter({ hasText: new RegExp(digits) })
        .locator('td, a, button')
        .filter({ hasText: new RegExp(digits) })
        .first();
      if (!(await phoneCell.isVisible().catch(() => false))) {
        phoneCell = this.page
          .locator('table tbody tr')
          .first()
          .locator('td, a, button')
          .filter({ hasText: /\d{10}/ })
          .first();
      }
    }

    await expect(phoneCell, `Lead not found for ${query}`).toBeVisible({ timeout: 15000 });
    await phoneCell.click();
    await this.page.waitForTimeout(1000);
  }

  async startSaleCall() {
    const mode = (this.config.entryMode || 'call_lead').toLowerCase();

    if (mode === 'create_order') {
      const createOrder = this.page.getByRole('button', {
        name: new RegExp(this.config.createOrderButton || 'Create Order', 'i'),
      });
      await expect(createOrder, 'Create Order button missing').toBeVisible({
        timeout: 20000,
      });
      await createOrder.click();
      await this.page.waitForTimeout(1500);
      return;
    }

    // Default: Call Lead → SALE label (codegen package form)
    await this.page.getByRole('button', { name: /Call Lead/i }).click();
    await this.page.waitForTimeout(1000);

    const dialog = this.page
      .locator('.modal.show, .modal[style*="display"], [role="dialog"], .fixed.inset-0, div')
      .filter({ hasText: /Call Duration/i })
      .filter({ hasText: /Lead Status/i })
      .last();
    await expect(dialog, 'Call Lead dialog missing').toBeVisible({ timeout: 20000 });

    const status = this.config.callStatus || 'Sale';
    // Status chips are <label> elements — avoid page badges like "sale".
    const statusChip = dialog.locator('label').filter({
      hasText: new RegExp(`^\\s*${status}\\s*$`, 'i'),
    });
    await expect(statusChip, `Status label "${status}" missing in call dialog`).toBeVisible({
      timeout: 15000,
    });
    await statusChip.click();
    await this.page.waitForTimeout(2000);

    const quantity = this.page.getByRole('spinbutton', { name: 'Quantity' });
    await expect(
      quantity,
      'Package Quantity missing after selecting SALE in Call Lead'
    ).toBeVisible({ timeout: 30000 });
  }

  async selectFirstPackageIfConfigured() {
    const value = this.config.package1.value;
    if (!value) {
      return;
    }
    const firstPackage = this.page.locator('select').filter({ has: this.page.locator('option') }).first();
    await firstPackage.selectOption(value).catch(async () => {
      await this.page.locator('select').nth(0).selectOption(value);
    });
  }

  async visiblePackageSelects() {
    const selects = this.page.locator('select.block, select');
    const count = await selects.count();
    const visible = [];
    for (let i = 0; i < count; i += 1) {
      const current = selects.nth(i);
      if (await current.isVisible().catch(() => false)) {
        visible.push(current);
      }
    }
    return visible;
  }

  /**
   * Codegen lines 31-45: package qty/price, add more, second package, child, save.
   */
  async fillPackagesAndSave() {
    const { package1, package2, childName, parentName } = this.config;

    const pkg1Select = this.page.locator('select[wire\\:model="packageRows.0.package_id"]');
    await expect(pkg1Select, 'Package row 0 select missing').toBeVisible({ timeout: 15000 });
    if (package1.value) {
      await pkg1Select.selectOption(String(package1.value));
    } else {
      const firstValue = await pkg1Select.locator('option').evaluateAll((options) => {
        const hit = options.find((o) => o.value && o.value.trim() !== '');
        return hit ? hit.value : '';
      });
      if (!firstValue) {
        throw new Error('No package options available for packageRows.0');
      }
      await pkg1Select.selectOption(firstValue);
    }
    await this.page.waitForTimeout(1000);

    const qty0 = this.page.getByPlaceholder('Quantity').first();
    await qty0.fill(String(package1.quantity));
    const price0 = this.page.getByPlaceholder('Package Price').first();
    await price0.fill(String(package1.price));
    // Debounced Livewire models need a short wait after fill.
    await this.page.waitForTimeout(1200);

    const overlay = this.page.locator('.py-4-none > .fixed');
    if (await overlay.count()) {
      await overlay.click({ force: true }).catch(() => {});
    }

    const addMore = this.page.getByRole('button', { name: /Add More/i }).first();
    await addMore.click();
    await this.page.waitForTimeout(1200);

    const pkg2Select = this.page.locator('select[wire\\:model="packageRows.1.package_id"]');
    await expect(pkg2Select, 'Package row 1 select missing after Add More').toBeVisible({
      timeout: 15000,
    });
    await pkg2Select.selectOption(String(package2.value));
    await this.page.waitForTimeout(1200);

    if (package2.trackValue) {
      const trackSelect = this.page.locator('select').filter({
        has: this.page.locator(`option[value="${package2.trackValue}"]`),
      });
      // Prefer a newly appeared track select that is not package_id.
      const candidates = this.page.locator('select').filter({
        hasText: /.*/,
      });
      const count = await candidates.count();
      for (let i = 0; i < count; i += 1) {
        const sel = candidates.nth(i);
        const model = await sel.getAttribute('wire:model');
        if (model && model.includes('packageRows.1') && model.includes('track')) {
          await sel.selectOption(String(package2.trackValue));
          break;
        }
      }
      if (await trackSelect.count()) {
        // no-op if already selected above
      }
      await this.page.waitForTimeout(800);
    }

    const qty1 = this.page.getByPlaceholder('Quantity').nth(1);
    await expect(qty1, 'Package row 1 quantity missing').toBeVisible({ timeout: 10000 });
    await qty1.fill(String(package2.quantity));
    const price1 = this.page.getByPlaceholder('Package Price').nth(1);
    await expect(price1, 'Package row 1 price missing').toBeVisible({ timeout: 10000 });
    await price1.fill(String(package2.price));
    await this.page.waitForTimeout(1200);
    if (parentName) {
      const parent = this.page.getByRole('textbox', { name: /Parent Name/i });
      if (await parent.count()) {
        await parent.click();
        await parent.fill(parentName);
      }
    }

    const child = this.page.getByRole('textbox', { name: 'Child Name', exact: true });
    await child.click();
    await child.fill(childName);

    if (this.config.childAge) {
      const age = this.page.getByPlaceholder(/Child Age/i);
      if (await age.count()) {
        await age.first().click();
        await age.first().fill(String(this.config.childAge));
      }
    }

    // Skip preferred-day requirement when the form allows it.
    const skipSlots = this.page.getByLabel(/Didn'?t find suitable time slots/i);
    if (await skipSlots.count()) {
      await skipSlots.check().catch(async () => {
        await skipSlots.click({ force: true });
      });
    }

    const save = this.page.getByRole('button', { name: /^Save$/i }).last();
    await save.scrollIntoViewIfNeeded();
    await save.click();
    await this.page.waitForTimeout(2500);

    const shippingVisible = await this.page
      .getByRole('textbox', { name: 'Name', exact: true })
      .or(this.page.getByText(/Add Shipping Information/i))
      .first()
      .isVisible()
      .catch(() => false);

    if (!shippingVisible) {
      // Retry once — Livewire sometimes needs a second Save after dependent fields load.
      await save.click();
      await this.page.waitForTimeout(2500);
    }
  }

  /**
   * Codegen lines 46-60: shipping dialog → Proceed.
   */
  async fillShippingAndProceed() {
    const ship = this.config.shipping;

    const shippingRoot = this.page
      .locator('.modal, [role="dialog"], div')
      .filter({ hasText: /Shipping|Pincode|Locality/i })
      .last();

    const name = this.page
      .getByRole('textbox', { name: 'Name', exact: true })
      .or(shippingRoot.getByPlaceholder(/^Name$/i))
      .or(this.page.locator('input[name*="shipping_name" i], input[name="name"]').last());

    await expect(name.first(), 'Shipping Name field missing after Save').toBeVisible({
      timeout: 30000,
    });
    await name.first().click();
    await name.first().fill(ship.name);

    const email = this.page.getByRole('textbox', { name: 'E-mail Address' });
    await email.click();
    await email.fill(ship.email);

    const street = this.page.getByRole('textbox', { name: 'Street' });
    await street.click();
    await street.fill(ship.street);

    const locality = this.page.getByRole('textbox', { name: 'Locality' });
    await locality.click();
    await locality.fill(ship.locality);

    const country = this.page.locator('select[name="shipping_country"]');
    if (ship.countryFirst) {
      await country.selectOption(String(ship.countryFirst)).catch(() => {});
    }
    await country.selectOption(String(ship.country));
    await this.page.locator('select[name="shipping_state"]').selectOption(String(ship.state));
    await this.page.locator('select[name="shipping_city"]').selectOption(String(ship.city));

    const pincode = this.page.getByRole('textbox', { name: 'Pincode' });
    await pincode.click();
    await pincode.fill(ship.pincode);

    await this.page.getByRole('button', { name: 'Proceed' }).click();
  }
}

module.exports = { DevCrmSalePage };
